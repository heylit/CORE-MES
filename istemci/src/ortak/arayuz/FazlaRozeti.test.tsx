import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { FazlaAyrintisiCevabi, FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { anahtarlar } from '../veri/anahtarlar.ts';
import { BildirimSaglayici } from './Bildirim.tsx';
import { FazlaRozeti } from './FazlaRozeti.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const OZET: FazlaOzeti = { istenen: '7', gerceklesen: '14', birim: 'adet', fazla: '7', bildirilen: 0, durum: 'acik', kabul: null };
const AYRINTI: FazlaAyrintisiCevabi = {
  belgeNo: 'ORN-SA-1', kalemAdi: 'ORN mil', firmaAd: 'ORN Tedarik', ozet: OZET, bildirimIdler: [],
  hareketler: [
    { anahtar: 'teslim:2', tur: 'teslim', belgeNo: 'ORN-MK-2', malKabulId: 82, miktar: '7', birim: 'adet', zaman: '2026-12-23T08:00:00.000Z', kisiAd: 'ORN Depocu', engel: null },
    { anahtar: 'teslim:1', tur: 'teslim', belgeNo: 'ORN-MK-1', malKabulId: 81, miktar: '7', birim: 'adet', zaman: '2026-12-22T08:00:00.000Z', kisiAd: 'ORN Depocu', engel: 'ORN engel nedeni.' },
  ],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });
function goster({ islemler = ['stok.giris', 'stok.geri-al', 'sayfa.stok'], ozet = OZET as FazlaOzeti | null, dogru = () => json(200, { ...AYRINTI, ozet: { ...OZET, durum: 'kabul' } }) } = {}) {
  const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
  const oku = vi.fn(() => json(200, AYRINTI));
  vi.stubGlobal('fetch', vi.fn(async (yol: string, ayar?: RequestInit) => {
    istekler.push({ yontem: ayar?.method ?? 'GET', yol: String(yol), govde: ayar?.body === undefined ? null : JSON.parse(String(ayar.body)) });
    return ayar?.method === 'POST' ? dogru() : oku();
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  istemci.setQueryData(anahtarlar.oturum, { islemler });
  const satir = vi.fn(), degisti = vi.fn();
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
    <div onClick={satir}><FazlaRozeti ozet={ozet} hedef={{ siparisSatirId: 41 }} ad="ORN mil" degisti={degisti} /></div>
  </MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { istekler, oku, satir, degisti };
}
const ac = async () => { fireEvent.click(screen.getByRole('button', { name: 'ORN mil: Fazla +7 adet. Ayrıntı' })); return within(await screen.findByRole('dialog', { name: 'ORN-SA-1: fazla' })); };

describe('fazla rozeti ve penceresi (4827)', () => {
  it('fazla yoksa çizilmez; okuma yetkisi olmayana yalnız yazıdır', () => {
    goster({ ozet: null });
    expect(screen.queryByText(/Fazla/)).toBeNull();
    cleanup();
    goster({ islemler: ['sayfa.stok'] });
    expect(screen.getByText('Fazla +7 adet')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('pencere fazlayı oluşturan kayıtları, belge bağını ve düzeltme engelini gösterir; satırın tıklaması çalışmaz', async () => {
    const { satir, istekler } = goster();
    const p = await ac();
    expect(satir).not.toHaveBeenCalled();
    expect(istekler[0]!.yol).toMatch(/\/stok\/fazla\?siparisSatirId=41$/);
    const [bir, iki] = within(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' })).getAllByRole('listitem');
    expect(within(bir!).getByRole('link').getAttribute('href')).toBe('/stok/mal-kabul/82');
    expect(bir!.textContent).toContain('ORN Depocu');
    expect(iki!.textContent).toContain('ORN engel nedeni.');
    fireEvent.click(p.getByText('ORN Tedarik'));
    expect(satir).not.toHaveBeenCalled();
  });

  it('"Fazla doğru" kişinin gördüğü sayıyı ve notu gönderir; ekran verisini yeniden okur', async () => {
    const { istekler, degisti } = goster();
    const p = await ac();
    fireEvent.change(p.getByRole('textbox', { name: /Not/ }), { target: { value: ' ORN yedek gönderdi ' } });
    fireEvent.click(p.getByRole('button', { name: 'Fazla doğru' }));
    await waitFor(() => expect(degisti).toHaveBeenCalledTimes(1));
    expect(istekler.find((x) => x.yontem === 'POST')!.govde).toEqual({ siparisSatirId: 41, fazla: '7', bildirimIdler: [], aciklama: 'ORN yedek gönderdi' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('fazla arada değiştiyse pencere açık kalır ve yeni sayı okunur', async () => {
    const { oku, degisti } = goster({ dogru: () => json(409, { hata: { kod: 'CAKISMA', ileti: 'Fazla bu arada değişti.' } }) });
    const p = await ac();
    oku.mockImplementation(() => json(200, { ...AYRINTI, ozet: { ...OZET, gerceklesen: '15', fazla: '8' } }));
    fireEvent.click(p.getByRole('button', { name: 'Fazla doğru' }));
    expect(await p.findByText('8 adet')).toBeTruthy();
    expect(degisti).not.toHaveBeenCalled();
  });

  it('düzeltme yetkisi olmayan görür ama kabul edemez; stok sayfasına giremeyen belgeye bağ görmez', async () => {
    goster({ islemler: ['satin-alma.oku'] });
    const p = await ac();
    expect(p.queryByRole('button', { name: 'Fazla doğru' })).toBeNull();
    expect(p.queryByRole('textbox')).toBeNull();
    expect(p.queryByRole('link')).toBeNull();
    expect(p.getByText('ORN-MK-2')).toBeTruthy();
    expect(p.queryByText(/Fazla doğru/)).toBeNull();
    expect(p.getByText(/yetkisi olan kişi yapar/)).toBeTruthy();
  });
});
